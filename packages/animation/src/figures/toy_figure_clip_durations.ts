/**
 * The lengths of the shared Toy Figure clips (M21 contract §15.3), apart from their keys: the
 * built-in mesh meta `mesh.toy-figure` needs only these, so the engine registers `anim.toy-figure`
 * at setup while the keyframe data (`TOY_FIGURE_CLIPS`) stays out of the eager bundle (§2.3) and
 * loads with the first Toy Figure. `toy_figure_clips_test.ts` keeps both equal.
 *
 * @module
 */

import type { ToyFigureClipName } from "./toy_figure_clips.ts";

/** Duration in seconds of every shared clip, by name. */
export const TOY_FIGURE_CLIP_DURATIONS: Readonly<Record<ToyFigureClipName, number>> = Object
  .freeze({
    idle: 2,
    walk: 1,
    run: 0.6,
    jump: 0.3,
    fall: 0.5,
    land: 0.25,
    hurt: 0.4,
    victory: 1.5,
    interact: 0.6,
    carry: 1,
    talk: 1,
  });
