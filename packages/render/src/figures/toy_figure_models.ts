/**
 * The seam between the engine's Toy Figure glue and render (M21 contract §15.2): the Resource
 * `toyFigureModels` holds, per Toy Figure Entity, the generated figure, its retargeted clips and
 * its painted face atlas. The engine registers the Resource and fills it; render's model slots
 * draw an Entity whose `model.asset` is {@link TOY_FIGURE_MESH_ASSET} from it as a `SkinnedMesh`
 * (`backend/figures/`). Type-only plus two constants: importing it never loads three.js.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { GeneratedFigure } from "@toyart/procgen";

/** The `model.asset` of a Toy Figure Entity (animation's `TOY_FIGURE_MESH_ID`). */
export const TOY_FIGURE_MESH_ASSET = "mesh.toy-figure";

/** Name of the Resource {@link ToyFigureModelSource}. */
export const TOY_FIGURE_MODELS_RESOURCE = "toyFigureModels";

/** One keyframe track of a retargeted clip (animation's `RetargetedTrack`). */
export interface ToyFigureClipTrack {
  readonly bone: string;
  readonly property: "quaternion" | "position";
  readonly times: Float32Array;
  readonly values: Float32Array;
}

/** One clip of the shared set, retargeted onto a figure. */
export interface ToyFigureClip {
  readonly name: string;
  readonly durationS: number;
  readonly tracks: readonly ToyFigureClipTrack[];
}

/** A painted face atlas (4 × 2 cells, RGBA8: R ink, G highlight, B blush, A coverage). */
export interface ToyFigureFaceAtlas {
  /** Cache key of the pixels (`faceAtlasCacheKey`): equal keys share one texture. */
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

/** What render draws for one Toy Figure Entity. */
export interface ToyFigureModel {
  readonly figure: GeneratedFigure;
  readonly clips: readonly ToyFigureClip[];
  readonly faceAtlas: ToyFigureFaceAtlas;
  /** The face ink, "#RRGGBB" (the glue resolves the spec's Palette Slot when it generates). */
  readonly faceColor: string;
  /** Increments when the figure is generated again (a Quality switch): render rebuilds it. */
  readonly version: number;
}

/** Resource `toyFigureModels` as render reads it. */
export interface ToyFigureModelSource {
  /** The Entity's figure, or undefined while it is generated. */
  model(entity: EntityId): ToyFigureModel | undefined;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    /** Since M21 (§15.2): the Toy Figures render draws, filled by the engine glue. */
    toyFigureModels: ToyFigureModelSource;
  }
}
