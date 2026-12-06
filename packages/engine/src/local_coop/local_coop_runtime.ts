/**
 * The lazy co-op runtime (M20 contract §2.2, §12): loaded through `local_coop_lazy.ts` only when
 * `localPlayers.max > 1`. It installs the Local Player driver of `@toyart/input/local` with the
 * Game's device sources and composes the co-op parts:
 *
 * - `TickFraming` + `KeepInFrame` (§8.5): the Group Camera's Tick framing, push, catch-up;
 * - `GroupPlacement` + `SlotSpawns` (§9.2, §9.3): Characters per slot, `respawnNearGroup`;
 * - `PlayerHud`, `OffscreenArrows`, `PlayerBadges`, `DeviceLostPrompts` (§4.4, §10.2–10.4), styled
 *   by the co-op style sheet of `local_coop_css.ts`;
 * - `LocalCoopRoom` (§11.5): guest seats of the Game's realtime connection.
 *
 * The four engine Systems of §12.3 forward to {@link LocalCoopRuntimeImpl}'s methods.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { LocalPlayerDriver } from "@toyart/input";
import { installLocalPlayerDriver } from "@toyart/input/local";
import { realtimeGlueOf } from "../net/realtime_glue.ts";
import { DeviceLostPrompts } from "./device_lost_prompt.ts";
import { GroupPlacement } from "./group_placement.ts";
import { KeepInFrame } from "./keep_in_frame.ts";
import { mountLocalCoopCss } from "./local_coop_css.ts";
import { LocalCoopRoom } from "./local_coop_room.ts";
import type { LocalCoopContext, LocalCoopRuntime } from "./local_coop_types.ts";
import { OffscreenArrows } from "./offscreen_arrows.ts";
import { PlayerBadges } from "./player_badges.ts";
import { PlayerHud } from "./player_hud.ts";
import { SlotSpawns } from "./slot_spawns.ts";
import { TickFraming } from "./tick_framing.ts";

/** The co-op runtime of one Game. */
export class LocalCoopRuntimeImpl implements LocalCoopRuntime {
  readonly world: World;
  readonly driver: LocalPlayerDriver;
  readonly framing: TickFraming;
  readonly placement: GroupPlacement;
  readonly keepInFrame: KeepInFrame;
  readonly spawns: SlotSpawns;
  readonly hud: PlayerHud;
  readonly arrows: OffscreenArrows;
  readonly badges: PlayerBadges;
  readonly prompts: DeviceLostPrompts;
  readonly room: LocalCoopRoom;
  readonly #context: LocalCoopContext;
  /** Removes the co-op style sheet (a no-op without a ui document). */
  readonly #unmountCss: () => void;
  /** `localPlayers.version` the presentation was last updated for (-1: never). */
  #seenVersion = -1;

  constructor(context: LocalCoopContext) {
    const world = context.world;
    const options = context.options;
    this.#context = context;
    this.world = world;
    this.driver = installLocalPlayerDriver(world, {
      max: options.max,
      joining: options.joining,
      keyboardSplit: options.keyboardSplit,
      devices: context.devices,
    });
    this.framing = new TickFraming(world, () => context.view().aspect());
    this.placement = new GroupPlacement(world, this.framing, context.physics);
    this.keepInFrame = new KeepInFrame(world, this.framing, this.placement);
    this.spawns = new SlotSpawns(
      world,
      this.placement,
      () => options.prefab ?? context.projectPrefab,
    );
    this.hud = new PlayerHud(world, (slot) => context.hudElement(slot));
    this.arrows = new OffscreenArrows(world, context.view);
    this.badges = new PlayerBadges(world);
    this.prompts = new DeviceLostPrompts(world, options.deviceLost);
    const document = world.resource("ui").document;
    this.#unmountCss = document === null ? () => {} : mountLocalCoopCss(document);
    this.room = new LocalCoopRoom(world, () => {
      const glue = realtimeGlueOf(world);
      return glue === undefined || glue.room.status === "offline" ? null : glue.client;
    });
  }

  spawnsTick(tick: number): void {
    this.spawns.tick(tick);
  }

  pushTick(): void {
    this.keepInFrame.push();
  }

  framingTick(tick: number): void {
    this.framing.update(tick);
    this.keepInFrame.catchUp();
  }

  frame(): void {
    const localPlayers = this.world.resource("localPlayers");
    if (localPlayers.version !== this.#seenVersion) {
      this.#seenVersion = localPlayers.version;
      this.prompts.update();
      this.hud.update(this.prompts.promptSlots);
      this.#context.changed(localPlayers.players);
    }
    const options = this.#context.options;
    this.arrows.frame(options.arrows);
    this.badges.frame(options.badges);
    this.room.frame();
  }

  respawn(entity: EntityId): boolean {
    return this.placement.respawn(entity);
  }

  dispose(): void {
    this.badges.dispose();
    this.arrows.dispose();
    this.hud.dispose();
    this.prompts.dispose();
    this.framing.withdraw();
    this.driver.dispose();
    this.#unmountCss();
  }
}

/** Installs the driver and the co-op parts into `context.world` (`LocalCoopModule`). */
export function createLocalCoopRuntime(context: LocalCoopContext): LocalCoopRuntime {
  return new LocalCoopRuntimeImpl(context);
}
