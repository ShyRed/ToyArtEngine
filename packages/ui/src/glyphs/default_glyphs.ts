/**
 * Engine default Glyphs (INP-08, M05 contract §9.3): vendor-neutral, position-based descriptions
 * generated in code for every control id (keycaps, a four-dot face-button diamond or numbered pads,
 * bumpers, triggers, sticks, D-pad, the two center pills, mouse, touch, WASD and Arrows) and for
 * key composites. Keycap labels here are the code's own character or the English engine name;
 * `ui.glyphs` replaces them with the Player's layout and locale (§9.3).
 *
 * @module
 */

import { type Binding, formatBinding } from "@toyart/input";
import { type ControlShape, controlShape } from "./control_shapes.ts";
import { ENGINE_STRING_TABLES } from "../localization/engine_strings.ts";
import type { GlyphDescription } from "./glyph_set_format.ts";
import {
  arrowKeyShape,
  bumperShape,
  centerShape,
  clusterShape,
  dpadShape,
  keyPairShape,
  mouseShape,
  numberedPadShape,
  stickShape,
  touchShape,
  triggerShape,
} from "./glyph_shapes.ts";
import type { GamepadGlyphStyle } from "./ui_glyphs.ts";

/** Keycap labels of key ids: the layout character or the localized name (from `ui.glyphs`). */
export type KeyLabeler = (code: string) => string;

const ENGLISH = ENGINE_STRING_TABLES[0].strings;

/** The English fallback label of a key code: its character, else `engine.keycap.<code>` in English. */
export function englishKeyLabel(code: string): string {
  const shape = controlShape(code);
  if (shape?.kind === "key" && shape.char !== undefined) return shape.char;
  return ENGLISH[`engine.keycap.${code}`] ?? code;
}

/** The default Glyph of a control in the given gamepad face-button style. */
export function defaultGlyph(control: Binding, style: GamepadGlyphStyle): GlyphDescription {
  return glyphWithLabels(control, style, englishKeyLabel);
}

/**
 * The default Glyph of a control with keycap labels from `labelOf` (the layout-aware labels of
 * `ui.glyphs`). Unknown ids render as a "?" keycap.
 */
export function glyphWithLabels(
  control: Binding,
  style: GamepadGlyphStyle,
  labelOf: KeyLabeler,
): GlyphDescription {
  if (typeof control !== "string") {
    if (control.composite === "2d") {
      return clusterShape({
        up: labelOf(control.up),
        down: labelOf(control.down),
        left: labelOf(control.left),
        right: labelOf(control.right),
      });
    }
    return keyPairShape(labelOf(control.negative), labelOf(control.positive));
  }
  const shape = controlShape(formatBinding(control));
  if (shape === undefined) return { kind: "key", label: "?" };
  return glyphOfShape(control, shape, style, labelOf);
}

function glyphOfShape(
  id: string,
  shape: ControlShape,
  style: GamepadGlyphStyle,
  labelOf: KeyLabeler,
): GlyphDescription {
  switch (shape.kind) {
    case "key":
      return { kind: "key", label: labelOf(id) };
    case "arrowKey":
      return arrowKeyShape(shape.direction);
    case "cluster":
      return shape.keys === "Arrows" ? clusterShape("arrows") : clusterShape({
        up: labelOf("KeyW"),
        left: labelOf("KeyA"),
        down: labelOf("KeyS"),
        right: labelOf("KeyD"),
      });
    case "face":
      return style === "numbered"
        ? numberedPadShape(shape.position)
        : { kind: "face", position: shape.position };
    case "bumper":
      return bumperShape(shape.side);
    case "trigger":
      return triggerShape(shape.side);
    case "center":
      return centerShape(shape.side);
    case "stick":
      return stickShape(shape.side, shape.detail);
    case "dpad":
      return dpadShape(shape.arm);
    case "mouse":
      return mouseShape(shape.part);
    case "touch":
      return touchShape(shape.part);
  }
}
