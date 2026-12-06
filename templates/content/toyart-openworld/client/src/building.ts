/**
 * Building: B enters Build Mode, a Gameplay Kit feature. A ghost box 2 m in front of the Player
 * Character shows where the selected palette entry goes (green within 8 m, red beyond), `E` places
 * it, Shift removes it, the arrow keys pick another entry and the mouse wheel turns it.
 *
 * - Offline the kit builds locally (nothing is kept after a reload).
 * - In a Room the server decides: Kit Pieces go through `EditKitPiece`, Prefabs through
 *   `BuildPlace` / `BuildRemove`. It checks the edit permission, the range, the quota and the cost
 *   (`Server/Rules/ToyGameRules.cs` prices the Prefabs in wood), writes the Game World's Edit Layer
 *   and every Player sees the result.
 *
 * - {@link BUILD_PALETTE}: what can be built; add an entry here and, for a Prefab, its cost on the
 *   server.
 * - Resource `building`: the Build Mode once created ({@link connectBuilding} gives the factory).
 * - System `toggleBuildMode`: B enters or leaves Build Mode.
 *
 * @module
 */

import { defineResource, defineSystem, type Game, type ResourceData } from "@toyart/engine";
import { type BuildMode, type BuildPaletteEntry, createBuildMode } from "@toyart/engine/kit";

/**
 * The Build Mode palette: three Kit Pieces of the engine's Kit Sets (auto-tiling: neighbouring
 * pieces join up) and the Game's two buildable Prefabs. Labels are String Table keys.
 */
export const BUILD_PALETTE: readonly BuildPaletteEntry[] = [
  { kind: "kitPiece", kit: "kit.picket-fence", piece: "auto", labelKey: "build.fence" },
  { kind: "kitPiece", kit: "kit.stone-wall", piece: "auto", labelKey: "build.wall" },
  { kind: "kitPiece", kit: "kit.stone-path", piece: "auto", labelKey: "build.path" },
  { kind: "prefab", prefab: "prefab.crate", labelKey: "build.crate" },
  { kind: "prefab", prefab: "prefab.barrel", labelKey: "build.barrel" },
];

/** What the `building` Resource holds. */
export interface Building {
  /** Player 1's Build Mode, created on the first B press; null before. */
  mode: BuildMode | null;
  /** Creates the Build Mode for the Game ({@link connectBuilding}); null before. */
  create: (() => BuildMode) | null;
}

/** Resource "building": Player 1's Build Mode. */
export const BuildingResource = defineResource("building", {
  doc:
    "Player 1's Build Mode (created on the first B press) and its factory (set by connectBuilding).",
  create: (): Building => ({ mode: null, create: null }),
});

declare module "@toyart/core" {
  interface ResourceTypes {
    building: ResourceData<typeof BuildingResource>;
  }
}

/**
 * Lets the `toggleBuildMode` System create Build Mode for `game` (Build Mode needs the Game, a
 * System only gets the World). `connectOnline` calls it; returns the function that undoes it.
 */
export function connectBuilding(game: Game): () => void {
  const building = game.world.resource("building");
  building.create = () => createBuildMode(game, { palette: BUILD_PALETTE });
  return () => {
    building.mode?.dispose();
    building.mode = null;
    building.create = null;
  };
}

/** True while Player 1 is in Build Mode (the bell ignores `E` then: it places). */
export function isBuilding(building: Building): boolean {
  return building.mode?.active === true;
}

/** Tick: B (gamepad North) enters Build Mode, and leaves it again. */
export const toggleBuildMode = defineSystem({
  doc: "B / gamepad North enters or leaves Player 1's Build Mode.",
  phase: "tick",
  run(world) {
    if (!world.resource("input").pressed("toggleBuild")) return;
    const building = world.resource("building");
    if (building.mode === null) {
      if (building.create === null) return; // not connected (a test without connectOnline)
      building.mode = building.create();
    }
    if (building.mode.active) building.mode.exit();
    else building.mode.enter();
  },
});
