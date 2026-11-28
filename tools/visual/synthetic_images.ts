/**
 * Synthetic 8-bit images for the comparator and probe tests (M03 contract §16.0, the comparator
 * sensitivity table): anti-aliased discs and rings, seeded noise, color patches. Test support only.
 *
 * @module
 */

import { type RgbaImage, solidImage } from "./rgba_image.ts";

/** An 8-bit sRGB color. */
export type Rgb = readonly [number, number, number];

/** A copy of `image` with independent pixels. */
export function cloneImage(image: RgbaImage): RgbaImage {
  return { width: image.width, height: image.height, rgba: image.rgba.slice() };
}

/** Blend `color` over the pixel at (x, y) with `alpha` (0..1) in 8-bit sRGB, rounding. */
export function blendPixel(image: RgbaImage, x: number, y: number, color: Rgb, alpha: number) {
  const i = (y * image.width + x) * 4;
  for (let c = 0; c < 3; c++) {
    image.rgba[i + c] = Math.round(image.rgba[i + c] * (1 - alpha) + color[c] * alpha);
  }
}

/**
 * Paint an anti-aliased annulus `inner < r <= outer` around (cx, cy) with 4×4 supersampling,
 * scaled by `opacity`. `inner` 0 paints a disc.
 */
export function paintRing(
  image: RgbaImage,
  center: { readonly x: number; readonly y: number },
  inner: number,
  outer: number,
  color: Rgb,
  opacity = 1,
): void {
  const samples = 4;
  const x0 = Math.max(0, Math.floor(center.x - outer - 1));
  const x1 = Math.min(image.width - 1, Math.ceil(center.x + outer + 1));
  const y0 = Math.max(0, Math.floor(center.y - outer - 1));
  const y1 = Math.min(image.height - 1, Math.ceil(center.y + outer + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let covered = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples - center.x;
          const py = y + (sy + 0.5) / samples - center.y;
          const r = Math.hypot(px, py);
          if (r > inner && r <= outer) covered++;
        }
      }
      if (covered > 0) blendPixel(image, x, y, color, opacity * covered / (samples * samples));
    }
  }
}

/** Fill the rectangle [x, x + width) × [y, y + height) with `color`. */
export function fillRect(
  image: RgbaImage,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  color: Rgb,
): void {
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) blendPixel(image, x, y, color, 1);
  }
}

/** mulberry32: a tiny seeded PRNG in [0, 1). */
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

/** A copy with ±1 LSB (or 0) of seeded noise on every color channel. */
export function withNoise(image: RgbaImage, seed: number): RgbaImage {
  const random = seededRandom(seed);
  const out = cloneImage(image);
  for (let i = 0; i < out.rgba.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const step = Math.floor(random() * 3) - 1;
      out.rgba[i + c] = Math.min(255, Math.max(0, out.rgba[i + c] + step));
    }
  }
  return out;
}

/** A `width × height` image of vertical stripes of `colors`, each `stripe` px wide. */
export function stripes(width: number, height: number, colors: readonly Rgb[], stripe: number) {
  const image = solidImage(width, height, colors[0]);
  for (let x = 0; x < width; x++) {
    const color = colors[Math.floor(x / stripe) % colors.length];
    fillRect(image, { x, y: 0, width: 1, height }, color);
  }
  return image;
}
