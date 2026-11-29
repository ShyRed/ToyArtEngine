/**
 * Type fixture for the `<toy-glyph>` JSX augmentation of `@toyart/ui/preact` (M05 §14): `deno check`
 * fails when the element or one of its attributes is not typed. Never imported at runtime.
 *
 * @module
 */

import type { VNode } from "preact";
import "./mod.ts";

/** Every documented attribute of the Glyph element, as Game code writes it in a `.tsx` file. */
export function glyphExamples(): VNode[] {
  return [
    <toy-glyph key="jump" action="jump" />,
    <toy-glyph key="interact" action="interact" label="none" class="toy-hint--keyboard" />,
    <toy-glyph key="south" control="Gamepad.South" device="gamepad" label="control" />,
    <toy-glyph key="move" action="move" label="full" />,
  ];
}

// @ts-expect-error: "loud" is not a Glyph label mode.
export const wrongLabel: VNode = <toy-glyph action="jump" label="loud" />;
