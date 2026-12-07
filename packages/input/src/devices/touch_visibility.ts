/**
 * Whether the on-screen touch controls show (the `touchControls` option, INP-03; M18 contract
 * §12.3). The controls themselves are the lazy `@toyart/input/touch` runtime; this eager check
 * decides the default device and whether the engine loads that runtime at start.
 *
 * @module
 */

/** Decide whether the controls show: "on" always, "off" never, "auto" on touch devices. */
export function touchControlsVisible(
  mode: "auto" | "on" | "off",
  isTouchDevice: boolean,
): boolean {
  return mode === "on" || (mode === "auto" && isTouchDevice);
}
