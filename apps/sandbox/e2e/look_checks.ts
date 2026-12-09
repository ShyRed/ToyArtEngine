/**
 * The browser-free rules of the M21 e2e tests (M21 contract §17, §18, §20.1): the page query of a
 * Level at a Quality with frozen render time, which logged codes fail a render check, and whether a
 * capture is a drawn Frame. `look_page.ts` drives the browser with these. Not a test file.
 *
 * @module
 */

import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";

/** The frozen render time of the M21 pages, seconds (the visual manifest's default, §16). */
export const LOOK_FROZEN_TIME_S = 12.5;

/**
 * How long a Look Target page may take to become ready, ms. A cold open at `high` generates and
 * bakes every Texture Bake, Impostor atlas and Toy Figure and compiles every pipeline behind the
 * loading Screen; SwiftShader does all of it on the CPU. Measured cold at `high` on a desktop
 * CPU: desert 93 s, village 140 s, meadow 172 s, glade 350 s (147 s Texture Bakes, 158 s
 * warm-up).
 */
export const LOOK_READY_TIMEOUT_MS = 600_000;

/** Options of {@link lookQuery}. */
export interface LookQueryOptions {
  /** Pin render time (`?frozen=`); default true. */
  readonly frozen?: boolean;
  /** More query parameters (`nocache`, `paused`, ...). */
  readonly extra?: Readonly<Record<string, string>>;
}

/** `level=&quality=&renderer=&automation=1&ui=0[&frozen=12.5]` plus `extra`. */
export function lookQuery(
  level: string,
  quality: string,
  backend: "webgpu" | "webgl2",
  options: LookQueryOptions = {},
): string {
  const params = new URLSearchParams({
    level,
    quality,
    renderer: backend,
    automation: "1",
    ui: "0",
  });
  if (options.frozen ?? true) params.set("frozen", String(LOOK_FROZEN_TIME_S));
  for (const [key, value] of Object.entries(options.extra ?? {})) params.set(key, value);
  return params.toString();
}

/** One `__toyart.errors()` entry. */
export interface LoggedEntry {
  readonly code: string;
  readonly level: "warn" | "error";
  readonly message: string;
}

/**
 * The entries that fail an M21 render check, as "CODE message": every error, and the warnings
 * TAE2013 (a pipeline rebuilt outside a Quality switch or warm-up) and TAE2023 (pipeline budget).
 */
export function failingEntries(entries: readonly LoggedEntry[]): string[] {
  return entries.filter((e) => e.level === "error" || e.code === "TAE2013" || e.code === "TAE2023")
    .map((e) => `${e.code} ${e.message}`);
}

/** Fewest distinct colours a drawn Frame has (a blank or black canvas has one or two). */
export const MIN_DRAWN_COLORS = 16;
/** Mean of the RGB channels above which a Frame is not black (0..255). */
export const MIN_MEAN_CHANNEL = 8;

/** Null when `image` looks like a drawn Frame, else why not (black, blank). */
export function undrawnProblem(image: RgbaImage): string | null {
  let sum = 0;
  const colors = new Set<number>();
  for (let i = 0; i < image.rgba.length; i += 4) {
    const [r, g, b] = [image.rgba[i], image.rgba[i + 1], image.rgba[i + 2]];
    sum += r + g + b;
    if (colors.size < MIN_DRAWN_COLORS) colors.add((r << 16) | (g << 8) | b);
  }
  const pixels = image.rgba.length / 4;
  const mean = pixels === 0 ? 0 : sum / (pixels * 3);
  if (mean < MIN_MEAN_CHANNEL) return `black Frame (mean channel ${mean.toFixed(1)})`;
  if (colors.size < MIN_DRAWN_COLORS) return `blank Frame (${colors.size} colours)`;
  return null;
}

/** Mean absolute RGB difference of two same-sized crops (0..255); throws on a size mismatch. */
export function meanAbsoluteDifference(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`size ${a.width}x${a.height} differs from ${b.width}x${b.height}`);
  }
  let sum = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) sum += Math.abs(a.rgba[i + c] - b.rgba[i + c]);
  }
  return sum / ((a.rgba.length / 4) * 3);
}

/** The `width × height` crop of `image` centred on (`cx`, `cy`), clamped to the image. */
export function cropAround(
  image: RgbaImage,
  cx: number,
  cy: number,
  width: number,
  height: number,
): RgbaImage {
  const w = Math.min(width, image.width);
  const h = Math.min(height, image.height);
  const x0 = Math.max(0, Math.min(image.width - w, Math.round(cx - w / 2)));
  const y0 = Math.max(0, Math.min(image.height - h, Math.round(cy - h / 2)));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * image.width + x0) * 4;
    rgba.set(image.rgba.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, rgba };
}
