/**
 * The sandbox's Levels by name (M02 contract §11.1, M03 contract §13.1–§13.2, M04 §14.6): `main.ts`
 * looks up `?level=` here, the level Actions switch between them, and replays find a recording's
 * start Level by `meta.level`.
 *
 * Two kinds: code Levels ({@link sandboxLevels}, what the M02 recordings and M03 tests use) and Level
 * documents under `content/levels/` ({@link sandboxDocumentLevels}, by Asset ID). Each key equals its
 * Level's `name`.
 *
 * @module
 */

import { assetTypeOf, isAssetId, type LevelDefinition, type LevelSource } from "@toyart/engine";
import { helloLevel } from "../hello_level.ts";
import { flashTestLevel } from "./flash_test_level.ts";
import { platformerCourse } from "./platformer_course.ts";
import { platformerStorybook } from "./platformer_storybook.ts";
import { referenceDiorama } from "./reference/reference_diorama.ts";
import { referenceStorybook } from "./reference/reference_storybook.ts";
import { thirdpersonPark } from "./thirdperson_park.ts";
import { topdownYard } from "./topdown_yard.ts";
import { toyFigureCrowd } from "./toy_figure_crowd.ts";

/**
 * True in dev builds and builds made with `VITE_TOYART_AUTOMATION=true` (the e2e build). A module
 * constant over the literal `import.meta.env` members: Vite replaces them and the minifier folds
 * the constant, so a plain production build drops the `flashTest` Level (M18 §13.7).
 */
export const FLASH_TEST_IN_BUILD: boolean =
  // @ts-expect-error: Vite replaces import.meta.env at build time; Deno does not declare it.
  import.meta.env?.DEV !== false ||
  // @ts-expect-error: as above.
  import.meta.env?.VITE_TOYART_AUTOMATION === "true";

/** Every sandbox Level, keyed by its name. */
export const sandboxLevels: Readonly<Record<string, LevelDefinition>> = {
  hello: helloLevel,
  platformerCourse: platformerCourse(),
  topdownYard: topdownYard(),
  thirdpersonPark: thirdpersonPark(),
  referenceDiorama: referenceDiorama(),
  referenceStorybook: referenceStorybook(),
  platformerStorybook: platformerStorybook(),
  // M21 §15: 25 Toy Figures from seeds (PROC-35, ANI-16).
  toyFigureCrowd: toyFigureCrowd(),
  // M18 §13.7: the Flash Limiter fixture, in dev and automation builds only (folded away otherwise).
  ...(FLASH_TEST_IN_BUILD ? { flashTest: flashTestLevel() } : {}),
};

/** Sandbox Levels that are Level documents in `content/levels/`: name -> Asset ID. */
export const sandboxDocumentLevels: Readonly<Record<string, string>> = {
  assetsDemo: "level.assets-demo",
  /** The M13 sample Open World (streams Chunks; needs the Game server, `deno task dev`). */
  openWorld: "level.open-world",
  /** The M14 sound garden: impacts, ambience, reverb, music and captions (`?level=soundGarden`). */
  soundGarden: "level.sound-garden",
  /** The M15 music box: Music Zones, stems, MIDI tunes and the KeyM panel (`?level=musicBox`). */
  musicBox: "level.music-box",
  /** The M20 co-op yard: a Group Camera for up to four Local Players and its panel (`?level=coopYard`). */
  coopYard: "level.coop-yard",
  /** M21 Look Target LT-1 Mushroom Meadow (side view, Storybook golden-backlight). */
  lookMeadow: "level.look-meadow",
  /** M21 Look Target LT-2 Forest Glade (third person, Diorama misty-morning). */
  lookGlade: "level.look-glade",
  /** M21 Look Target LT-3 Toy Village (three-quarter, Diorama warm-afternoon). */
  lookVillage: "level.look-village",
  /** M21 Look Target LT-4 Desert Diorama (three-quarter, warm-afternoon with a hotter grade). */
  lookDesert: "level.look-desert",
};

/** Every sandbox Level name, code Levels first. */
export const sandboxLevelNames: readonly string[] = [
  ...Object.keys(sandboxLevels),
  ...Object.keys(sandboxDocumentLevels),
];

/**
 * The code Level or the Level document's Asset ID named `name`. A valid `level.*` Asset ID is
 * returned as it is (`?level=level.assets-demo`, or a Level file that exists only in dev);
 * undefined for an unknown name or a malformed ID (`main.ts` then falls back to "hello").
 */
export function sandboxLevelSource(name: string): LevelSource | undefined {
  if (Object.hasOwn(sandboxLevels, name)) return sandboxLevels[name];
  if (Object.hasOwn(sandboxDocumentLevels, name)) return sandboxDocumentLevels[name];
  return isAssetId(name) && assetTypeOf(name) === "level" ? name : undefined;
}
