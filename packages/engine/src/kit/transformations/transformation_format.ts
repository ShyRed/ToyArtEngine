/**
 * The `worldTransformation` Data Document (M16 contract §15.1): timed stages of style, music, SFX,
 * particles, Signals and Component patches, and the world Flag that records it. File
 * `content/transformations/<name>.transformation.json`, Asset ID `transformation.<name>`. Validated
 * on import and on load (TAE9040).
 *
 * @module
 */

/** One stage of a World Transformation Event; every field but `id` and `atS` is optional. */
export interface WorldTransformationStage {
  readonly id: string;
  /** Seconds from the start; non-decreasing over the stages. */
  readonly atS: number;
  /** A Style blend through `style.transition` over `durationS`. */
  readonly style?: Readonly<Record<string, unknown>> & { readonly durationS?: number };
  /** Music changes through `game.audio.music`. */
  readonly music?: {
    readonly intensity?: number;
    readonly section?: string;
    readonly layers?: Readonly<Record<string, boolean | null>>;
  };
  /** A 2D Sound Reference. */
  readonly sfx?: string;
  /** At most 8 particle bursts. */
  readonly particles?: readonly {
    readonly preset: string;
    readonly position: readonly [number, number, number];
    readonly count?: number;
  }[];
  /** Signals to set. */
  readonly signals?: Readonly<Record<string, boolean>>;
  /** At most 32 patches of non-networked Level Entities by Stable ID. */
  readonly patches?: readonly {
    readonly entity: string;
    readonly component: string;
    readonly data?: Readonly<Record<string, unknown>>;
    readonly remove?: boolean;
  }[];
}

/** A worldTransformation document. */
export interface WorldTransformationDocument {
  readonly type: "worldTransformation";
  readonly formatVersion: 1;
  readonly id: string;
  /** The world Flag that records that the transformation happened. */
  readonly flag: string;
  /** At most 16 stages. */
  readonly stages: readonly WorldTransformationStage[];
}

/** The format's limits (§15.1). */
export const WORLD_TRANSFORMATION_LIMITS: Readonly<{
  stages: 16;
  particles: 8;
  patches: 32;
}> = Object.freeze({ stages: 16, particles: 8, patches: 32 });
