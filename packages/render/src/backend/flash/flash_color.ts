/**
 * Resolves a Screen Flash colour (A11Y-09; M18 contract §13.7): a Palette Slot or hex through the
 * backend's {@link ColorResolver} against the Frame's interpolated Palette Vector (an unknown slot
 * warns TAE4002 once and flashes magenta) into the linear-sRGB `flashColor` uniform. Runs when a
 * flash starts or extends, never per Frame.
 *
 * @module
 */

import type { ColorRef } from "@toyart/core";
import type { StyleState } from "@toyart/style";
import type { LinearColorTarget } from "../color_math.ts";
import type { ColorResolver } from "../color_resolver.ts";

/** Writes the linear sRGB of `color` into `out`. */
export function resolveFlashColor(
  colors: Pick<ColorResolver, "source" | "writeLinear">,
  style: StyleState,
  framePalette: Readonly<Float64Array>,
  color: ColorRef,
  out: LinearColorTarget,
): void {
  colors.writeLinear(colors.source(color), style, framePalette, out);
}
