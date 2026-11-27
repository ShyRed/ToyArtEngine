/**
 * @toyart/ui: Framework-agnostic HTML/CSS overlay layer for game UI.
 *
 * Responsibilities:
 * - Overlay root on top of the canvas with named slots (for example `hud-top`, `hud-bottom`,
 *   `center`, `modal`).
 * - Mount any DOM node into a slot; reactive bindings from game state to DOM.
 * - On-screen touch controls.
 * - An optional Preact binding (subpath export, added later) so game UIs can use Preact components.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const uiInfo: PackageInfo = {
  name: "@toyart/ui",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};
