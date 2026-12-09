/**
 * The Look Target Levels (M21 contract §17.1) and the Toy Figure crowd as the e2e tests, the
 * probe, the frame budget and the Art Review sheet see them: `?level=` name, Asset ID, source file
 * and camera rig. Every Level exists, so the e2e and size tests call {@link requireLevel}, which
 * fails on a missing Level file (a renamed or deleted Level never turns an exit-criterion test into
 * a skip). Only the Art Review sheet and the frame-rate probe, which also run on partial checkouts,
 * ask {@link levelAvailable} and report a missing Level with {@link missingLevelNote}. Not a test
 * file.
 *
 * @module
 */

/** The `?level=` names of the four Look Target Levels. */
export type LookLevelName = "lookMeadow" | "lookGlade" | "lookVillage" | "lookDesert";

/** One Look Target Level (§17.1). */
export interface LookLevel {
  /** `?level=` name. */
  readonly name: LookLevelName;
  /** Short id used in case names (`look-<slug>-<quality>`). */
  readonly slug: "meadow" | "glade" | "village" | "desert";
  readonly assetId: string;
  /** Repository-relative Level document. */
  readonly file: string;
  /** Look Target id of `docs/art-style/look-targets.md`. */
  readonly lookTarget: string;
  /** The camera rig the Level uses. */
  readonly rig: "side" | "follow" | "threeQuarter";
}

/** The Qualities a Look Target is checked at, in Quality order (`look_targets.e2e.ts`). */
export const LOOK_QUALITIES = ["low", "medium", "high", "ultra"] as const;

/** The four Look Target Levels in LT order. */
export const LOOK_LEVELS: readonly LookLevel[] = [
  {
    name: "lookMeadow",
    slug: "meadow",
    assetId: "level.look-meadow",
    file: "apps/sandbox/content/levels/look-meadow.level.json",
    lookTarget: "LT-1",
    rig: "side",
  },
  {
    name: "lookGlade",
    slug: "glade",
    assetId: "level.look-glade",
    file: "apps/sandbox/content/levels/look-glade.level.json",
    lookTarget: "LT-2",
    rig: "follow",
  },
  {
    name: "lookVillage",
    slug: "village",
    assetId: "level.look-village",
    file: "apps/sandbox/content/levels/look-village.level.json",
    lookTarget: "LT-3",
    rig: "threeQuarter",
  },
  {
    name: "lookDesert",
    slug: "desert",
    assetId: "level.look-desert",
    file: "apps/sandbox/content/levels/look-desert.level.json",
    lookTarget: "LT-4",
    rig: "threeQuarter",
  },
];

/** The code Level of the Toy Figure crowd (M21 §15, stream F) and its source file. */
export const TOY_FIGURE_CROWD = {
  name: "toyFigureCrowd",
  file: "apps/sandbox/src/levels/toy_figure_crowd.ts",
} as const;

/** The repository root. */
const REPO_ROOT = new URL("../../../", import.meta.url);

/** The source file of a Level name of this module, or null for another Level (always available). */
export function levelSourceFile(name: string): string | null {
  if (name === TOY_FIGURE_CROWD.name) return TOY_FIGURE_CROWD.file;
  return LOOK_LEVELS.find((level) => level.name === name)?.file ?? null;
}

/** Whether the Level `name` exists in this checkout (Levels this module does not list always do). */
export async function levelAvailable(name: string): Promise<boolean> {
  const file = levelSourceFile(name);
  if (file === null) return true;
  try {
    return (await Deno.stat(new URL(file, REPO_ROOT))).isFile;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

/** The skip message for a Level that does not exist in this checkout. */
export function missingLevelNote(name: string, what: string): string {
  const file = levelSourceFile(name) ?? name;
  return `${what} skipped: Level ${name} does not exist (${file})`;
}

/**
 * Rejects when the source file of Level `name` (by default the file this module lists for it) does
 * not exist; Levels this module does not list always pass.
 */
export async function requireLevel(
  name: string,
  file: string | null = levelSourceFile(name),
): Promise<void> {
  if (file === null) return;
  try {
    if ((await Deno.stat(new URL(file, REPO_ROOT))).isFile) return;
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  throw new Error(`Level ${name} is missing: ${file} does not exist`);
}

/** The Look Target Levels that exist in this checkout, in LT order. */
export async function availableLookLevels(): Promise<LookLevel[]> {
  const found: LookLevel[] = [];
  for (const level of LOOK_LEVELS) {
    if (await levelAvailable(level.name)) found.push(level);
  }
  return found;
}
