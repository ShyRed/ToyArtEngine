/**
 * The seam between the eager co-op glue (`local_coop_glue.ts`) and the lazy co-op runtime
 * (`local_coop_runtime.ts`, M20 contract §2.2, §12): what the glue hands the runtime and what the
 * runtime gives back. Types only, written by hand so eager modules can type the `import()` result
 * without a static edge to the runtime (the layering test counts type imports as edges).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { DeviceTargets, LocalPlayer, LocalPlayerSlot } from "@toyart/input";
import type { CameraPhysics } from "@toyart/render";
import type { UiElement, UiProjector } from "@toyart/ui";
import type { ResolvedLocalPlayersOptions } from "./local_players_options.ts";

/** The device sources the Local Player driver attaches (§3.4); omitted members attach nothing. */
export type LocalCoopDevices = Partial<
  Pick<DeviceTargets, "keyboard" | "pointer" | "getGamepads" | "keyboardScope">
>;

/** What the browser Game tells the co-op runtime about its view (headless: nothing). */
export interface LocalCoopView {
  /** Width / height of the last rendered Frame (Tick framing, §8.5). */
  aspect(): number;
  /** Projects Entities into Overlay px (off-screen arrows, §10.3). */
  readonly projector: UiProjector | null;
  /** The Overlay's width in CSS px (off-screen arrows). */
  viewportWidth(): number;
  /** The Overlay's height in CSS px. */
  viewportHeight(): number;
}

/** What the glue hands the runtime when it installs it. */
export interface LocalCoopContext {
  readonly world: World;
  readonly options: ResolvedLocalPlayersOptions;
  readonly devices: LocalCoopDevices;
  /** Ground rays for placements (§9.3): the engine's late-bound physics seam. */
  readonly physics: Pick<CameraPhysics, "groundBelow">;
  /** The Project's `multiplayer.playerPrefab`, or null (§9.2). */
  readonly projectPrefab: string | null;
  /** The view seams; headless Games give the defaults (16/9, no projector). */
  view(): LocalCoopView;
  /** The HUD panel element of a slot (created by the facade, mounted by the runtime). */
  hudElement(slot: LocalPlayerSlot): UiElement | null;
  /** Calls the `game.localPlayers.onChange` listeners. */
  changed(players: readonly LocalPlayer[]): void;
}

/** The installed co-op runtime (one per Game, from `start()` to `stop()`). */
export interface LocalCoopRuntime {
  /** `engine.localPlayerSpawns` (preTick, after input.latch): spawns and despawns per slot. */
  spawnsTick(tick: number): void;
  /** `engine.groupPush` (tick, after engine.playerIntent): the push clamps. */
  pushTick(): void;
  /** `engine.groupFraming` (postTick, after physicsWriteback): Tick framing and catch-up. */
  framingTick(tick: number): void;
  /** `engine.localCoopUi` (preRender): HUD panels, arrows, badges, prompts, guest seats. */
  frame(): void;
  /** `respawnNearGroup` (§9.3). */
  respawn(entity: EntityId): boolean;
  /** Detaches everything and uninstalls the driver. */
  dispose(): void;
}

/** What `import("./local_coop_runtime.ts")` provides. */
export interface LocalCoopModule {
  /** Installs the driver and the co-op parts into `context.world`. */
  createLocalCoopRuntime(context: LocalCoopContext): LocalCoopRuntime;
}
