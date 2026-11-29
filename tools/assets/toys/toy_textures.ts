/**
 * Procedural textures of the sandbox (M04 §11.6): `felt-dots.png`, 256² tileable felt dots in
 * Diorama palette colors only (hard edges, so no pixel leaves the palette), 8-bit RGBA.
 *
 * @module
 */

import type { RgbaImage } from "../../visual/rgba_image.ts";
import { paletteHex } from "./toy_materials.ts";

/** A small deterministic PRNG (mulberry32): same seed, same sequence on every platform. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RGBA bytes of a Palette Slot. */
function slotRgba(slot: string): [number, number, number, number] {
  const hex = paletteHex(slot);
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
    255,
  ];
}

/** Felt background slot. */
const FELT_BACKGROUND = "mint";
/** Dot slots. */
const FELT_DOTS: readonly string[] = ["coral", "sunflower", "sky-blue", "lavender", "cream"];

/** One dot: center, radius (px) and color. */
interface Dot {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly color: readonly number[];
}

/** The dots: one per cell of an 8 × 8 grid, jittered, seeded. */
function feltDots(size: number, cells: number): Dot[] {
  const random = seededRandom(0x7e1d07);
  const cell = size / cells;
  const dots: Dot[] = [];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      dots.push({
        x: (column + 0.5) * cell + (random() - 0.5) * cell * 0.35,
        y: (row + 0.5) * cell + (random() - 0.5) * cell * 0.35,
        radius: cell * (0.18 + random() * 0.1),
        color: slotRgba(FELT_DOTS[Math.floor(random() * FELT_DOTS.length)]),
      });
    }
  }
  return dots;
}

/** Distance on a torus of `size` (so the texture tiles). */
function wrappedDelta(a: number, b: number, size: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, size - d);
}

/** The 256² felt-dots image (tileable, palette colors only). */
export function feltDotsImage(size = 256): RgbaImage {
  const rgba = new Uint8Array(size * size * 4);
  const background = slotRgba(FELT_BACKGROUND);
  const dots = feltDots(size, 8);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color: readonly number[] = background;
      for (const dot of dots) {
        const dx = wrappedDelta(x + 0.5, dot.x, size);
        const dy = wrappedDelta(y + 0.5, dot.y, size);
        if (dx * dx + dy * dy <= dot.radius * dot.radius) {
          color = dot.color;
          break;
        }
      }
      rgba.set(color, (y * size + x) * 4);
    }
  }
  return { width: size, height: size, rgba };
}
