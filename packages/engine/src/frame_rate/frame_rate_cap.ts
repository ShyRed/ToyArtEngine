/**
 * The Frame Rate Cap values (REN-31; M18 contract §3, §7): the Local Settings value
 * `graphics.frameRateCap` and the `frameRateCap` Game option.
 *
 * @module
 */

/**
 * "auto": 30 on `low` with a coarse pointer, else the display rate; "display": the display rate;
 * "60" and "30": at most that many Frames per second.
 */
export type FrameRateCap = "auto" | "display" | "60" | "30";

/** Every {@link FrameRateCap}. */
export const FRAME_RATE_CAPS: readonly FrameRateCap[] = /* @__PURE__ */ Object.freeze([
  "auto",
  "display",
  "60",
  "30",
]);
