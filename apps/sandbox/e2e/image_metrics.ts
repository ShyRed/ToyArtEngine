/**
 * Image numbers of the M18 e2e tests (M18 contract §13.7, §17), pure: the mean OKLab ΔE of two
 * captures (`device_loss.e2e.ts`: the restored scene looks like the one before), the mean OKLab
 * lightness of a capture, and the luminance onsets of a series of captures (`flash_limiter.e2e.ts`:
 * the same rule as the Luminance Guard: mean L rising by at least 0.15 within 0.25 s).
 *
 * @module
 */

import { imageToOklab } from "../../../tools/visual/compare_images.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";

/** Mean per-pixel OKLab ΔE of two images of one size. */
export function meanDeltaE(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`size ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const labA = imageToOklab(a);
  const labB = imageToOklab(b);
  let sum = 0;
  for (let i = 0; i < labA.length; i += 3) {
    sum += Math.hypot(labA[i] - labB[i], labA[i + 1] - labB[i + 1], labA[i + 2] - labB[i + 2]);
  }
  return sum / (labA.length / 3);
}

/** Mean OKLab L (0..1) of an image. */
export function meanLightness(image: RgbaImage): number {
  const lab = imageToOklab(image);
  let sum = 0;
  for (let i = 0; i < lab.length; i += 3) sum += lab[i];
  return sum / (lab.length / 3);
}

/** One lightness sample: seconds and mean OKLab L. */
export interface LightnessSample {
  readonly timeS: number;
  readonly lightness: number;
}

/** The onset rule of §13.7. */
export const ONSET_RISE = 0.15;
export const ONSET_WINDOW_S = 0.25;

/**
 * Times of luminance onsets: a sample whose lightness is at least {@link ONSET_RISE} above the
 * lowest lightness of the previous {@link ONSET_WINDOW_S}; after an onset the next one needs the
 * lightness to have fallen again (one bright phase counts once).
 */
export function onsetTimes(samples: readonly LightnessSample[]): number[] {
  const onsets: number[] = [];
  let armed = true;
  let peak = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const { timeS, lightness } = samples[i];
    let low = Infinity;
    for (let j = i - 1; j >= 0 && timeS - samples[j].timeS <= ONSET_WINDOW_S; j--) {
      low = Math.min(low, samples[j].lightness);
    }
    if (!armed && lightness <= peak - ONSET_RISE) armed = true;
    if (armed && lightness - low >= ONSET_RISE) {
      onsets.push(timeS);
      armed = false;
      peak = lightness;
    } else if (!armed) {
      peak = Math.max(peak, lightness);
    }
  }
  return onsets;
}

/** The most onsets inside any window of one second. */
export function maxOnsetsPerSecond(onsets: readonly number[]): number {
  let best = 0;
  for (let i = 0; i < onsets.length; i++) {
    let count = 0;
    for (let j = i; j < onsets.length && onsets[j] - onsets[i] < 1 - 1e-6; j++) count++;
    best = Math.max(best, count);
  }
  return best;
}
