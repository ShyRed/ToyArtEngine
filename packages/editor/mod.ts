/**
 * @toyart/editor: The in-game editor, built with Preact + @preact/signals and loaded lazily.
 *
 * Responsibilities:
 * - Toggle in place with F1 inside the running game: pause simulation, switch to edit mode.
 * - Select, move and edit entities and their component data; undo/redo.
 * - Save levels, prefabs and recipes to the server.
 * - Edit generator parameters: CRITICAL ones are sent to the server, which regenerates affected
 *   chunks and pushes them back; COSMETIC previews run instantly on the client.
 * - On by default only in dev builds; games can opt in to shipping it.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const editorInfo: PackageInfo = {
  name: "@toyart/editor",
  version: "0.0.0",
  dependsOn: [
    "@toyart/core",
    "@toyart/render",
    "@toyart/input",
    "@toyart/assets",
    "@toyart/procgen",
    "@toyart/world",
    "@toyart/net",
    "@toyart/ui",
  ],
};
