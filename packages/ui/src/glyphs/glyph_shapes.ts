/**
 * The drawings of the engine default Glyphs (M05 contract §9.3), as structured shapes: SVG path
 * data with a role (`bg` = panel fill and outline, `fg` = outline stroke, `accent` = the highlighted
 * part) plus optional positioned labels. Every drawing is 32 units high, vendor-neutral and
 * position-based (a filled dot of a four-dot diamond, the left bumper, the right center pill).
 *
 * @module
 */

import type { GlyphDescription } from "./glyph_set_format.ts";
import type { Direction, FacePosition, PadSide, TouchPart } from "./control_shapes.ts";

/** A label drawn inside a generated shape (keycap letters of a cluster, touch button letters). */
export interface GlyphText {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly size: number;
}

/** A shape Glyph as Glyph Sets describe it. */
export type ShapeGlyph = Extract<GlyphDescription, { kind: "shape" }>;
type GlyphPath = ShapeGlyph["paths"][number];

/** A generated shape: a shape Glyph plus labels (only engine defaults carry labels). */
export interface GeneratedShape extends ShapeGlyph {
  readonly texts?: readonly GlyphText[];
}

/** A number for path data: at most two decimals, no trailing zeros. */
function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A circle as path data. */
export function circlePath(cx: number, cy: number, r: number): string {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${
    n(-2 * r)
  } 0Z`;
}

/** A rounded rectangle as path data. */
export function roundRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const right = w - 2 * r;
  const down = h - 2 * r;
  return `M${n(x + r)} ${n(y)}h${n(right)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}v${n(down)}a${
    n(r)
  } ${n(r)} 0 0 1 ${n(-r)} ${n(r)}h${n(-right)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}v${
    n(-down)
  }a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`;
}

/** A filled triangle pointing `direction`, centred on (cx, cy), `size` units from tip to base. */
export function trianglePath(cx: number, cy: number, size: number, direction: Direction): string {
  const half = size / 2;
  switch (direction) {
    case "up":
      return `M${n(cx)} ${n(cy - half)}L${n(cx + half)} ${n(cy + half)}H${n(cx - half)}Z`;
    case "down":
      return `M${n(cx)} ${n(cy + half)}L${n(cx + half)} ${n(cy - half)}H${n(cx - half)}Z`;
    case "left":
      return `M${n(cx - half)} ${n(cy)}L${n(cx + half)} ${n(cy - half)}V${n(cy + half)}Z`;
    case "right":
      return `M${n(cx + half)} ${n(cy)}L${n(cx - half)} ${n(cy - half)}V${n(cy + half)}Z`;
  }
}

const path = (d: string, role: GlyphPath["role"]): GlyphPath => ({ d, role });
const shape = (
  width: number,
  paths: readonly GlyphPath[],
  texts?: readonly GlyphText[],
): GeneratedShape => ({
  kind: "shape",
  viewBox: [0, 0, width, 32],
  paths,
  ...(texts === undefined ? {} : { texts }),
});

/**
 * Font size and width of a keycap or pill for `label` (wide labels grow, "Leertaste"). The sizes
 * are in viewBox units (height 32): at the default Glyph height of 1.5em over 16 px text, a short
 * label draws at 13.5 px and a long one at 10.5 px.
 */
export function keycapMetrics(label: string): { width: number; size: number } {
  const length = [...label].length;
  const size = length <= 2 ? 18 : 14;
  return { width: Math.max(32, Math.ceil(14 + length * size * 0.62)), size };
}

/** A keycap with a label; `pill` rounds it fully (text Glyphs of Glyph Sets). */
export function keycapShape(label: string, pill = false): GeneratedShape {
  const { width, size } = keycapMetrics(label);
  return shape(width, [path(roundRectPath(1.5, 1.5, width - 3, 29, pill ? 14.5 : 6), "bg")], [
    { x: width / 2, y: 16 + size * 0.36, label, size },
  ]);
}

/** A keycap with an arrow (the arrow keys). */
export function arrowKeyShape(direction: Direction): GeneratedShape {
  return shape(32, [
    path(roundRectPath(1.5, 1.5, 29, 29, 6), "bg"),
    path(trianglePath(16, 16, 11, direction), "accent"),
  ]);
}

const FACE_DOTS: Readonly<Record<FacePosition, readonly [number, number]>> = {
  north: [16, 6.5],
  east: [25.5, 16],
  south: [16, 25.5],
  west: [6.5, 16],
};

/** Four dots in a diamond; the dot at `position` is filled with the accent. */
export function faceDiamondShape(position: FacePosition): GeneratedShape {
  const paths: GlyphPath[] = [];
  for (const [name, [x, y]] of Object.entries(FACE_DOTS)) {
    paths.push(
      name === position ? path(circlePath(x, y, 5.5), "accent") : path(circlePath(x, y, 3.5), "fg"),
    );
  }
  return shape(32, paths);
}

/** Digits 1–4 as strokes (the numbered face-button style). */
const DIGIT_STROKES: readonly string[] = [
  "M13 11.5l4-2.5v14",
  "M12 12.5a4 4 0 1 1 7.2 2.4L12 23h8",
  "M12 9.5h8l-4.5 5a4.2 4.2 0 1 1-3.8 6.5",
  "M18 23V9l-7 9.5h10",
];

/** The face-button number by position: south 1, east 2, west 3, north 4. */
export const FACE_NUMBERS: Readonly<Record<FacePosition, 1 | 2 | 3 | 4>> = {
  south: 1,
  east: 2,
  west: 3,
  north: 4,
};

/** A round pad with the digit of `position` (the numbered style). */
export function numberedPadShape(position: FacePosition): GeneratedShape {
  return shape(32, [
    path(circlePath(16, 16, 13.5), "bg"),
    path(DIGIT_STROKES[FACE_NUMBERS[position] - 1], "fg"),
  ]);
}

/** A small outward arrow on the pad's `side` (the side marker of bumpers and triggers). */
function sideMarker(side: PadSide, y: number): GlyphPath {
  return path(side === "left" ? `M7 ${y}l-3 3l3 3` : `M25 ${y}l3 3l-3 3`, "fg");
}

/** A bumper: a rounded bar on one side above the outline of the pad's top. */
export function bumperShape(side: PadSide): GeneratedShape {
  const x = side === "left" ? 3 : 17;
  return shape(32, [
    path("M3 28Q3 16 10 14H22Q29 16 29 28", "fg"),
    path(roundRectPath(x, 4, 12, 6.5, 3.25), "accent"),
    sideMarker(side, 17),
  ]);
}

/** A trigger: a taller rounded shape on one side above the pad's top. */
export function triggerShape(side: PadSide): GeneratedShape {
  const x = side === "left" ? 4 : 19;
  return shape(32, [
    path("M3 30Q3 20 10 18H22Q29 20 29 30", "fg"),
    path(`M${x} 15V7Q${x} 2.5 ${x + 4.5} 2.5Q${x + 9} 2.5 ${x + 9} 7V15Z`, "accent"),
    sideMarker(side, 21),
  ]);
}

/** A stick: a ring with direction ticks, a press dot or one highlighted direction. */
export function stickShape(side: PadSide, detail: Direction | "press" | "any"): GeneratedShape {
  const paths: GlyphPath[] = [path(circlePath(16, 16, 11), "bg")];
  if (detail === "press") paths.push(path(circlePath(16, 16, 5), "accent"));
  else if (detail === "any") {
    paths.push(path("M13 10l3-3l3 3M13 22l3 3l3-3M10 13l-3 3l3 3M22 13l3 3l-3 3", "fg"));
  } else {
    const offset = { up: [16, 10], down: [16, 22], left: [10, 16], right: [22, 16] }[detail];
    paths.push(path(trianglePath(offset[0], offset[1], 7, detail), "accent"));
  }
  paths.push(path(circlePath(side === "left" ? 3.5 : 28.5, 3.5, 1.5), "fg"));
  return shape(32, paths);
}

const DPAD_ARMS: Readonly<Record<Direction, string>> = {
  up: roundRectPath(13, 4, 6, 8, 1.5),
  down: roundRectPath(13, 20, 6, 8, 1.5),
  left: roundRectPath(4, 13, 8, 6, 1.5),
  right: roundRectPath(20, 13, 8, 6, 1.5),
};

/** A cross with the bound arm (or every arm) filled. */
export function dpadShape(arm: Direction | "any"): GeneratedShape {
  const paths: GlyphPath[] = [path("M11.5 2.5h9v9h9v9h-9v9h-9v-9h-9v-9h9z", "bg")];
  const arms = arm === "any" ? (Object.keys(DPAD_ARMS) as Direction[]) : [arm];
  for (const name of arms) paths.push(path(DPAD_ARMS[name], "accent"));
  return shape(32, paths);
}

/** The two center buttons: Select = left pill, Start = right pill with three short lines. */
export function centerShape(side: PadSide): GeneratedShape {
  return shape(32, [
    path(roundRectPath(2.5, 10, 11.5, 12, 6), side === "left" ? "accent" : "fg"),
    path(roundRectPath(18, 10, 11.5, 12, 6), side === "right" ? "accent" : "fg"),
    path("M21.5 13.5h4.5M21.5 16h4.5M21.5 18.5h4.5", "fg"),
  ]);
}

/** A mouse with the left, right or middle button, the wheel or the motion highlighted. */
export function mouseShape(part: "left" | "right" | "middle" | "wheel" | "motion"): GeneratedShape {
  const paths: GlyphPath[] = [
    path(roundRectPath(9, 2, 14, 28, 7), "bg"),
    path("M9 13H23M16 2V13", "fg"),
  ];
  if (part === "left") paths.push(path("M10 13V9a6 6 0 0 1 5-5.9V13Z", "accent"));
  if (part === "right") paths.push(path("M17 13V3.1A6 6 0 0 1 22 9v4Z", "accent"));
  if (part === "middle" || part === "wheel") {
    paths.push(path(roundRectPath(14.5, 5, 3, 6, 1.5), "accent"));
  }
  if (part === "wheel") paths.push(path("M5 8l-2 2.5h4zM5 18l-2-2.5h4z", "fg"));
  if (part === "motion") {
    paths.push(path("M6 16H2m0 0l2-2m-2 2l2 2M26 16h4m0 0l-2-2m2 2l-2 2", "fg"));
  }
  return shape(32, paths);
}

/**
 * The touch controls: stick, drag, pinch, the touch buttons labelled "A"-"F" (A and B since M01),
 * and since M18 (§12.1) the menu button, the four swipes (an arrow from a fingertip) and the tap.
 */
export function touchShape(part: TouchPart): GeneratedShape {
  switch (part) {
    case "stick":
      return shape(32, [
        path(circlePath(16, 16, 12.5), "bg"),
        path(circlePath(16, 16, 5), "accent"),
      ]);
    case "drag":
      return shape(32, [
        path(circlePath(10, 22, 4.5), "accent"),
        path("M14 18L25 7m-6 0h6v6", "fg"),
      ]);
    case "pinch":
      return shape(32, [
        path(circlePath(11.5, 20.5, 3.5), "accent"),
        path(circlePath(20.5, 11.5, 3.5), "accent"),
        path("M8 24l-4.5 4.5M3.5 24.5v4h4M24 8l4.5-4.5M24.5 3.5h4v4", "fg"),
      ]);
    case "menu":
      return shape(32, [
        path(circlePath(16, 16, 13.5), "bg"),
        path("M10 11h12M10 16h12M10 21h12", "fg"),
      ]);
    case "tap":
      return shape(32, [
        path(circlePath(16, 16, 10), "bg"),
        path(circlePath(16, 16, 4.5), "accent"),
      ]);
    case "swipeUp":
    case "swipeDown":
    case "swipeLeft":
    case "swipeRight": {
      const direction = part.slice(5).toLowerCase() as Direction;
      const [dx, dy] = SWIPE_OFFSETS[direction];
      return shape(32, [
        path(circlePath(16 - dx, 16 - dy, 4), "accent"),
        path(trianglePath(16 + dx, 16 + dy, 9, direction), "fg"),
      ]);
    }
    default:
      return shape(32, [path(circlePath(16, 16, 13.5), "bg")], [
        { x: 16, y: 21.5, label: part.slice(6), size: 15 },
      ]);
  }
}

/** Where a swipe glyph's arrow sits relative to the centre (the fingertip sits opposite). */
const SWIPE_OFFSETS: Readonly<Record<Direction, readonly [number, number]>> = {
  up: [0, -7],
  down: [0, 7],
  left: [-7, 0],
  right: [7, 0],
};

/** Four small keycaps (up on top, left/down/right below), labelled or with arrows. */
export function clusterShape(
  labels: {
    readonly up: string;
    readonly down: string;
    readonly left: string;
    readonly right: string;
  } | "arrows",
): GeneratedShape {
  const keys: readonly [Direction, number, number][] = [
    ["up", 17, 1.5],
    ["left", 1.5, 17.5],
    ["down", 17, 17.5],
    ["right", 32.5, 17.5],
  ];
  const paths: GlyphPath[] = [];
  const texts: GlyphText[] = [];
  for (const [direction, x, y] of keys) {
    paths.push(path(roundRectPath(x, y, 14, 13, 3), "bg"));
    if (labels === "arrows") paths.push(path(trianglePath(x + 7, y + 6.5, 6, direction), "accent"));
    else texts.push({ x: x + 7, y: y + 10, label: labels[direction], size: 9 });
  }
  return shape(48, paths, labels === "arrows" ? undefined : texts);
}

/** Two keycaps side by side (a 1D key composite: negative, positive). */
export function keyPairShape(negative: string, positive: string): GeneratedShape {
  const left = keycapMetrics(negative);
  const right = keycapMetrics(positive);
  const width = left.width + right.width + 2;
  return shape(width, [
    path(roundRectPath(1.5, 1.5, left.width - 3, 29, 6), "bg"),
    path(roundRectPath(left.width + 3.5, 1.5, right.width - 3, 29, 6), "bg"),
  ], [
    { x: left.width / 2, y: 16 + left.size * 0.36, label: negative, size: left.size },
    {
      x: left.width + 2 + right.width / 2,
      y: 16 + right.size * 0.36,
      label: positive,
      size: right.size,
    },
  ]);
}
