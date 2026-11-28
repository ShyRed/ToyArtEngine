/**
 * Schema of the `palette` section (STY-01, STY-09).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";

/** Fields of a StylePalette. */
export const paletteFields = {
  slots: field.record(field.hex({ doc: "Slot color." }), {
    doc:
      'Named color slots (kebab-case ids, e.g. "felt-grass"); recipes and levels reference these.',
  }),
  ink: field.hex({ doc: "Darkest value: eyes, outline base, text." }),
  shadowTint: field.hex({ doc: "Hue that shadows are pulled toward." }),
  aoTint: field.hex({ doc: "Hue that ambient occlusion is pulled toward." }),
  sky: field.hex({ doc: "Hemisphere sky, rim tint, background clear color." }),
  horizon: field.hex({ doc: "Distance haze color." }),
  bounce: field.hex({ doc: "Hemisphere ground (warm bounce) color." }),
} satisfies Fields;
