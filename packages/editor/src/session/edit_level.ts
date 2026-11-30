/**
 * The `level` Resource around Edit States (M08 §4.1, §4.2): a code Level edited in place is
 * reloaded without its Level Script, and a Test Run that switched Levels (a Level Portal) puts the
 * Edit State's Level back when it stops.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { type LevelDefinition, type LevelDocument, loadLevel } from "@toyart/world";
import type { EditorHost } from "../host.ts";

/** The `level` Resource's state the editor reads, or null when the World has none. */
interface LevelState {
  readonly current: string | null;
  readonly currentId: string | null;
  readonly pending: string | null;
  readonly ready: Promise<void>;
  /** The loaded code Level (null for documents); read structurally (internal state). */
  readonly currentDefinition?: LevelDefinition | null;
  readonly currentSpawnPoint?: string;
}

/** The `level` Resource of `world`, or null. */
function levelStateOf(world: World): LevelState | null {
  const has = world.registry.resources().some((resource) => resource.name === "level");
  return has ? world.resource("level") as unknown as LevelState : null;
}

/**
 * Edit State of a Level without a document (base null): a code Level is loaded again with its
 * Level Script not run (§4.1, `loadLevel(..., { script: false })`), so a Test Run's
 * `runLevelScript` runs `setup` once instead of on top of the Entities it already spawned. Other
 * Worlds (no Level, or a document the editor could not fetch) are edited as they are.
 */
export function editLevelInPlace(world: World): void {
  const level = levelStateOf(world);
  const definition = level?.currentDefinition ?? null;
  if (level === null || definition === null) return;
  loadLevel(world, definition, level.currentSpawnPoint ?? "default", { script: false });
}

/**
 * Remembers the Edit State's Level at the start of a Test Run. The returned function (called when
 * it stops) reloads that Level without its Level Script when the `level` Resource moved to another
 * Level or has a request pending: the base document through `host.loadEditState`, or the code
 * Level. It returns `ready` when that load finishes later, else null.
 */
export function rememberEditLevel(
  host: Pick<EditorHost, "world" | "loadEditState">,
  base: LevelDocument | null,
): () => Promise<void> | null {
  const world = host.world;
  const start = levelStateOf(world);
  if (start === null) return () => null;
  const id = start.currentId;
  const name = start.current;
  const definition = start.currentDefinition ?? null;
  const spawnPoint = start.currentSpawnPoint ?? "default";
  return () => {
    const now = levelStateOf(world)!;
    if (now.currentId === id && now.current === name && now.pending === null) return null;
    if (base !== null) host.loadEditState(base);
    else if (definition !== null) loadLevel(world, definition, spawnPoint, { script: false });
    else return null;
    return now.pending === null ? null : now.ready;
  };
}
