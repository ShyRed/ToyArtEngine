/**
 * Base transitions (STY-05, M03 contract §4.4).
 *
 * `transition(spec, { durationS = 2, ease = "easeInOutSine" })` freezes the current base (a running
 * transition's in-between value included) as `fromBase`, resolves `toBase` from `spec` and lerps
 * `fromBase -> toBase` over `round(durationS / fixedDelta)` Ticks from the next `style.evaluate`.
 * On completion the base becomes `toBase` (no jump, `ease(1) = 1`) and `styleTransitionFinished`
 * `{ kind: "transition" }` is emitted in that Tick. `cancel()` keeps the in-between base. A target
 * whose `camera.projection` differs from the current base throws TAE4012 (§4.1).
 *
 * @module
 */

import { styleErrors } from "../style_errors.ts";
import type { StyleTransition, StyleTransitionOptions } from "../style_state.ts";
import type { StyleSpec } from "../style_spec.ts";
import {
  type BaseContext,
  buildStyleBase,
  snapshotBase,
  type StyleBase,
  withIndexRollback,
} from "./style_base.ts";
import { DEFAULT_STYLE_EASE, DEFAULT_TRANSITION_S } from "./transition_options.ts";
import type { BaseTransition, StyleStack } from "./style_stack.ts";
import { TickFade } from "./tick_fade.ts";

/** Starts a base transition on `stack` (options already validated) and returns its handle. */
export function startTransition(
  stack: StyleStack,
  context: BaseContext,
  spec: StyleSpec,
  options: StyleTransitionOptions | undefined,
  ids: { next: number },
): StyleTransition {
  const to = withIndexRollback(stack.index, () => {
    const target = buildStyleBase(spec, [], context);
    if (target.projection !== stack.projection) {
      throw styleErrors.projectionNotBlendable({
        site: "style.transition",
        from: stack.projection,
        to: target.projection,
      });
    }
    return target;
  });
  stack.syncCapacity();
  const from = currentBase(stack);
  if (stack.transition !== null) stack.transition.done = true;
  const record: BaseTransition = {
    id: ids.next++,
    from,
    to,
    fade: new TickFade(
      options?.durationS ?? DEFAULT_TRANSITION_S,
      options?.ease ?? DEFAULT_STYLE_EASE,
    ),
    progress: new Float64Array(1),
    done: false,
  };
  stack.transition = record;
  stack.dirty = true;
  return {
    id: record.id,
    get progress() {
      return record.progress[0];
    },
    get done() {
      return record.done;
    },
    cancel() {
      if (record.done) return;
      if (stack.transition === record) {
        stack.base = currentBase(stack);
        stack.transition = null;
        stack.dirty = true;
      }
      record.done = true;
    },
  };
}

/**
 * The base as last evaluated, frozen: the resting base, a running transition's in-between value,
 * or its `from` when it has not advanced yet.
 */
function currentBase(stack: StyleStack): StyleBase {
  const transition = stack.transition;
  if (transition === null) return stack.base;
  if (transition.fade.tick === 0) return transition.from;
  const side = transition.fade.eased[0] >= 0.5 ? transition.to : transition.from;
  return snapshotBase(stack.baseFrame, {
    template: side.template,
    moodSources: side.moodSources,
    blend: side.blend,
    overrides: side.overrides,
    projection: side.projection,
  });
}
