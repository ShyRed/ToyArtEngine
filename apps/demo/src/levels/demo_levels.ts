/**
 * Every Level of the demo by name: the targets `portal.target` may name (M02 contract §11.3).
 *
 * @module
 */

import type { LevelDefinition } from "@toyart/engine";
import { shelfOne } from "./shelf_one.ts";
import { tabletop } from "./tabletop.ts";

/** The demo's Levels, keyed by Level name. `portal.target` is one of these keys. */
export const demoLevels: Readonly<Record<string, LevelDefinition>> = { tabletop, shelfOne };

/** Number of gears placed in all demo Levels (the HUD's "of N"). */
export const DEMO_GEAR_COUNT: number = Object.values(demoLevels)
  .flatMap((level) => level.entities ?? [])
  .filter((entity) => entity.gear !== undefined).length;
