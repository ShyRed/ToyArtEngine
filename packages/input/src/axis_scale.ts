/**
 * The Axis scale seam (M18 contract §12.6): Target Assist's sticky aim slows the `look` Axis by
 * writing a scale cell the runtime multiplies into the Axis's device value, before camera rigs
 * read it. Engine-facing; Games read Axes as usual.
 *
 * @module
 */

import type { AxisName } from "./input_names.ts";
import { InputRuntime } from "./input_runtime.ts";
import type { Input } from "./input_state.ts";

/**
 * The scale cell of `axis` on `input` (`[0]`, default 1, applied from the next poll or latch), or
 * null when `input` is not the runtime `createInputPlugin` registers or has no such Axis.
 */
export function axisScaleCell(input: Input, axis: AxisName): Float64Array | null {
  if (!(input instanceof InputRuntime)) return null;
  if (!input.options.axes.some((entry) => entry.name === axis)) return null;
  return input.axisScale(axis);
}
