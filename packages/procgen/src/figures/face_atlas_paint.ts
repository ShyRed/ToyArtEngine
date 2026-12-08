/**
 * Paints a Face Decal atlas (M21 contract §15.4): 4 × 2 cells of `cellPx` pixels, one expression
 * per cell (the spare eighth repeats `neutral`), from signed distances of circles, ellipses, line
 * segments and arcs, antialiased over one pixel. Pure and backend-independent.
 *
 * Channels are masks, not colours, so the face material tints them with the face's Palette Slot:
 * R = ink (eyes, mouth), G = highlight (eye sparkle, button holes, drawn over ink), B = blush,
 * A = coverage (max of the three). Row 0 of the bytes is the bottom of the atlas (v = 0), and a
 * cell's local v grows upwards, so the material maps `uv` straight into the cell.
 *
 * - Implementation note (F): the contract draws the atlas with a fixed TSL graph on the GPU. It is
 *   painted on the CPU instead: the same pixels on every backend, testable in Deno, about 10 ms at
 *   the 256 px cells of `ultra`, and still cached under `bake`; only nine atlases exist per cell
 *   size (eyes × mouth), so it is paid once per style.
 *
 * @module
 */

import {
  FACE_ATLAS_COLUMNS,
  FACE_ATLAS_ROWS,
  FACE_EXPRESSIONS,
  type FaceExpression,
  type FaceStyle,
} from "./face_atlas_spec.ts";

/** One mark of a face in cell coordinates (0–1, v up), in a channel. */
type Mark =
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "ellipse"; x: number; y: number; rx: number; ry: number }
  | { kind: "segment"; ax: number; ay: number; bx: number; by: number; w: number }
  | { kind: "arc"; x: number; y: number; r: number; from: number; to: number; w: number }
  | { kind: "halfDisc"; x: number; y: number; r: number };

interface CellMarks {
  readonly ink: Mark[];
  readonly highlight: Mark[];
  readonly blush: Mark[];
}

const EYE_Y = 0.57;
const EYE_X = 0.17;
const MOUTH_Y = 0.3;
const LINE_W = 0.022;

/** The RGBA8 atlas of `face` with cells of `cellPx` (see the module doc). */
export function paintFaceAtlas(face: FaceStyle, cellPx: number): Uint8Array {
  const width = FACE_ATLAS_COLUMNS * cellPx;
  const height = FACE_ATLAS_ROWS * cellPx;
  const pixels = new Uint8Array(width * height * 4);
  for (let cell = 0; cell < FACE_ATLAS_COLUMNS * FACE_ATLAS_ROWS; cell++) {
    const expression = FACE_EXPRESSIONS[cell] ?? "neutral";
    const marks = cellMarks(face, expression);
    const left = (cell % FACE_ATLAS_COLUMNS) * cellPx;
    const bottom = Math.floor(cell / FACE_ATLAS_COLUMNS) * cellPx;
    for (let py = 0; py < cellPx; py++) {
      const v = (py + 0.5) / cellPx;
      for (let px = 0; px < cellPx; px++) {
        const u = (px + 0.5) / cellPx;
        const ink = coverage(marks.ink, u, v, cellPx);
        const highlight = coverage(marks.highlight, u, v, cellPx);
        const blush = coverage(marks.blush, u, v, cellPx);
        const at = ((bottom + py) * width + left + px) * 4;
        pixels[at] = Math.round(ink * 255);
        pixels[at + 1] = Math.round(highlight * 255);
        pixels[at + 2] = Math.round(blush * 255);
        pixels[at + 3] = Math.round(Math.max(ink, highlight, blush) * 255);
      }
    }
  }
  return pixels;
}

/** The marks of one expression. */
export function cellMarks(face: FaceStyle, expression: FaceExpression): CellMarks {
  const marks: CellMarks = { ink: [], highlight: [], blush: [] };
  for (const side of [-1, 1]) {
    const x = 0.5 + side * EYE_X;
    eyeMarks(marks, face, expression, x, side);
  }
  mouthMarks(marks, face, expression);
  if (expression === "happy") {
    for (const side of [-1, 1]) {
      marks.blush.push({ kind: "ellipse", x: 0.5 + side * 0.3, y: 0.43, rx: 0.075, ry: 0.045 });
    }
  }
  return marks;
}

function eyeMarks(
  marks: CellMarks,
  face: FaceStyle,
  expression: FaceExpression,
  x: number,
  side: number,
): void {
  switch (expression) {
    case "blink":
      marks.ink.push({ kind: "arc", x, y: EYE_Y + 0.03, r: 0.06, from: 200, to: 340, w: LINE_W });
      return;
    case "happy":
      marks.ink.push({ kind: "arc", x, y: EYE_Y - 0.03, r: 0.06, from: 20, to: 160, w: LINE_W });
      return;
    case "hurt": {
      const tip = x - side * 0.06;
      const back = x + side * 0.04;
      marks.ink.push({
        kind: "segment",
        ax: back,
        ay: EYE_Y + 0.05,
        bx: tip,
        by: EYE_Y,
        w: LINE_W,
      });
      marks.ink.push({
        kind: "segment",
        ax: back,
        ay: EYE_Y - 0.05,
        bx: tip,
        by: EYE_Y,
        w: LINE_W,
      });
      return;
    }
    default:
      openEye(marks, face, x, expression === "surprised" ? 1.3 : 1);
  }
}

function openEye(marks: CellMarks, face: FaceStyle, x: number, scale: number): void {
  switch (face.eyes) {
    case "dot":
      marks.ink.push({ kind: "circle", x, y: EYE_Y, r: 0.06 * scale });
      marks.highlight.push({ kind: "circle", x: x + 0.02, y: EYE_Y + 0.025, r: 0.018 * scale });
      return;
    case "oval":
      marks.ink.push({ kind: "ellipse", x, y: EYE_Y, rx: 0.048 * scale, ry: 0.085 * scale });
      marks.highlight.push({ kind: "circle", x: x + 0.015, y: EYE_Y + 0.04, r: 0.016 * scale });
      return;
    case "button":
      marks.ink.push({ kind: "circle", x, y: EYE_Y, r: 0.075 * scale });
      for (const dx of [-0.022, 0.022]) {
        marks.highlight.push({ kind: "circle", x: x + dx * scale, y: EYE_Y, r: 0.013 * scale });
      }
      return;
  }
}

function mouthMarks(marks: CellMarks, face: FaceStyle, expression: FaceExpression): void {
  switch (expression) {
    case "happy":
      marks.ink.push({ kind: "halfDisc", x: 0.5, y: MOUTH_Y + 0.04, r: 0.11 });
      return;
    case "hurt":
      zigzag(marks, [0.4, 0.45, 0.5, 0.55, 0.6], MOUTH_Y, 0.025);
      return;
    case "surprised":
      marks.ink.push({ kind: "arc", x: 0.5, y: MOUTH_Y, r: 0.045, from: 0, to: 360, w: LINE_W });
      return;
    case "talkA":
      marks.ink.push({ kind: "ellipse", x: 0.5, y: MOUTH_Y, rx: 0.07, ry: 0.06 });
      return;
    case "talkB":
      marks.ink.push({ kind: "ellipse", x: 0.5, y: MOUTH_Y, rx: 0.05, ry: 0.025 });
      return;
    default:
      restingMouth(marks, face);
  }
}

function restingMouth(marks: CellMarks, face: FaceStyle): void {
  switch (face.mouth) {
    case "smile":
      marks.ink.push({
        kind: "arc",
        x: 0.5,
        y: MOUTH_Y + 0.08,
        r: 0.1,
        from: 230,
        to: 310,
        w: LINE_W,
      });
      return;
    case "line":
      marks.ink.push({ kind: "segment", ax: 0.43, ay: MOUTH_Y, bx: 0.57, by: MOUTH_Y, w: LINE_W });
      return;
    case "open":
      marks.ink.push({ kind: "halfDisc", x: 0.5, y: MOUTH_Y + 0.03, r: 0.075 });
      return;
  }
}

function zigzag(marks: CellMarks, xs: readonly number[], y: number, amplitude: number): void {
  for (let i = 0; i + 1 < xs.length; i++) {
    const ay = y + (i % 2 === 0 ? amplitude : -amplitude);
    const by = y + (i % 2 === 0 ? -amplitude : amplitude);
    marks.ink.push({ kind: "segment", ax: xs[i], ay, bx: xs[i + 1], by, w: LINE_W });
  }
}

/** Antialiased coverage of the union of `marks` at (u, v): one pixel of edge. */
function coverage(marks: readonly Mark[], u: number, v: number, cellPx: number): number {
  let distance = Infinity;
  for (const mark of marks) distance = Math.min(distance, signedDistance(mark, u, v));
  return Math.min(1, Math.max(0, 0.5 - distance * cellPx));
}

/** Signed distance (cell units, negative inside) from (u, v) to `mark`. */
export function signedDistance(mark: Mark, u: number, v: number): number {
  switch (mark.kind) {
    case "circle":
      return Math.hypot(u - mark.x, v - mark.y) - mark.r;
    case "ellipse": {
      // A scaled-circle estimate: exact on the axes, good enough for small round marks.
      const k = Math.hypot((u - mark.x) / mark.rx, (v - mark.y) / mark.ry);
      return (k - 1) * Math.min(mark.rx, mark.ry);
    }
    case "segment":
      return segmentDistance(u, v, mark.ax, mark.ay, mark.bx, mark.by) - mark.w / 2;
    case "arc":
      return arcDistance(mark, u, v) - mark.w / 2;
    case "halfDisc": {
      const disc = Math.hypot(u - mark.x, v - mark.y) - mark.r;
      return Math.max(disc, v - mark.y);
    }
  }
}

function segmentDistance(
  u: number,
  v: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.min(1, Math.max(0, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(u - (ax + dx * t), v - (ay + dy * t));
}

/** Distance to an arc of a circle between two angles (degrees, counter-clockwise from +u). */
function arcDistance(
  arc: { x: number; y: number; r: number; from: number; to: number },
  u: number,
  v: number,
): number {
  const angle = ((Math.atan2(v - arc.y, u - arc.x) * 180) / Math.PI + 360) % 360;
  if (arc.to - arc.from >= 360 || (angle >= arc.from && angle <= arc.to)) {
    return Math.abs(Math.hypot(u - arc.x, v - arc.y) - arc.r);
  }
  const end = (degrees: number) => {
    const radians = (degrees * Math.PI) / 180;
    return Math.hypot(
      u - (arc.x + arc.r * Math.cos(radians)),
      v - (arc.y + arc.r * Math.sin(radians)),
    );
  };
  return Math.min(end(arc.from), end(arc.to));
}
