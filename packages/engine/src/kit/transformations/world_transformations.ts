/**
 * The `transformations` Resource's type (M16 contract §15.2, ADR 0108): plays World Transformation
 * Events offline and follows `WorldTransformationStarted` online; late joiners skip to the end state.
 *
 * @module
 */

import type { AssetId } from "@toyart/assets";

/** Resource "transformations". */
export interface WorldTransformations {
  /** Plays a transformation offline; online rejects with TAE9041 (start it from a Rule Handler). */
  play(id: AssetId): Promise<void>;
  /** Ids of the transformations playing now. */
  readonly active: readonly string[];
  /** True when the transformation's world Flag is set (`flags.get(doc.flag) !== 0`). */
  applied(id: string): boolean;
}
