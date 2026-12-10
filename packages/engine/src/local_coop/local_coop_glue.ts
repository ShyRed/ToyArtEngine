/**
 * The eager co-op glue of one Game (M20 contract §2.3, §12): the resolved `localPlayers` options,
 * the four co-op Systems (registered only when `max > 1`, their bodies forwarding to the lazy
 * runtime), the HUD panel elements and `onChange` listeners of `game.localPlayers`, and the
 * load and install of the lazy runtime that `start()` awaits before the first Frame.
 *
 * With `max` 1 (the default) no System is registered and nothing loads, so the schedule, the
 * State Hash and the bundle stay as in M15.
 *
 * Internal module.
 *
 * @module
 */

import { type AnySystemDefinition, defineSystem, type EntityId, type World } from "@toyart/core";
import type { LocalPlayer, LocalPlayerSlot } from "@toyart/input";
import type { CameraPhysics } from "@toyart/render";
import type { UiElement } from "@toyart/ui";
import { loadLocalCoop } from "./local_coop_lazy.ts";
import type {
  LocalCoopDevices,
  LocalCoopModule,
  LocalCoopRuntime,
  LocalCoopView,
} from "./local_coop_types.ts";
import type { ResolvedLocalPlayersOptions } from "./local_players_options.ts";

/** The view of a headless Game (and of a browser Game before its renderer reports one). */
const HEADLESS_VIEW: LocalCoopView = /* @__PURE__ */ Object.freeze({
  aspect: () => 16 / 9,
  projector: null,
  viewportWidth: () => 0,
  viewportHeight: () => 0,
});

const glues = new WeakMap<World, LocalCoopGlue>();

/** The co-op glue of `world`'s Game, or undefined (a World not made by `createGame`). */
export function localCoopGlueOf(world: World): LocalCoopGlue | undefined {
  return glues.get(world);
}

/** The co-op wiring of one Game. */
export class LocalCoopGlue {
  /** The checked `localPlayers` options. */
  readonly options: ResolvedLocalPlayersOptions;
  readonly #physics: Pick<CameraPhysics, "groundBelow">;
  readonly #projectPrefab: string | null;
  readonly #hudElements = new Map<LocalPlayerSlot, UiElement>();
  readonly #listeners = new Set<(players: readonly LocalPlayer[]) => void>();
  #world: World | null = null;
  #view: LocalCoopView = HEADLESS_VIEW;
  #loading: Promise<LocalCoopModule> | null = null;
  #runtime: LocalCoopRuntime | null = null;

  constructor(
    options: ResolvedLocalPlayersOptions,
    physics: Pick<CameraPhysics, "groundBelow">,
    projectPrefab: string | null,
  ) {
    this.options = options;
    this.#physics = physics;
    this.#projectPrefab = projectPrefab;
  }

  /** True when local co-op is on (`max > 1`): the Systems exist and `start()` loads the runtime. */
  get enabled(): boolean {
    return this.options.max > 1;
  }

  /** The installed runtime, or null (co-op off, before `start()` or after `stop()`). */
  get runtime(): LocalCoopRuntime | null {
    return this.#runtime;
  }

  /** The co-op Systems of §12.3 (none while co-op is off). */
  systems(): Record<string, AnySystemDefinition> {
    if (!this.enabled) return {};
    return {
      localPlayerSpawns: defineSystem({
        phase: "preTick",
        after: ["input.latch"],
        doc:
          "Spawns the Player Character of each Local Player that joined at this Tick and despawns those of Players who left (M20 §9.2).",
        run: (_world, { time }) => this.#runtime?.spawnsTick(time.tick),
      }),
      groupPush: defineSystem({
        phase: "tick",
        after: ["engine.playerIntent"],
        before: ["physics.controllers"],
        doc:
          "Group Camera keep-in-frame push: removes the outward part of a Player Character's move intent at the limit frame's edge (M20 §8.5).",
        run: () => this.#runtime?.pushTick(),
      }),
      groupFraming: defineSystem({
        phase: "postTick",
        after: ["physicsWriteback"],
        doc:
          "Publishes the Group Camera's Tick framing from the Players' simulated positions, then respawns Players left outside the frame for catchUpSeconds (M20 §8.5).",
        run: (_world, { time }) => this.#runtime?.framingTick(time.tick),
      }),
      localCoopUi: defineSystem({
        phase: "preRender",
        doc:
          "Local co-op presentation: HUD panels, off-screen arrows, Player badges, device-lost prompts, guest seats and game.localPlayers.onChange (M20 §10, §11.5).",
        run: () => this.#runtime?.frame(),
      }),
    };
  }

  /** Binds the glue to its World (engine Plugin setup); returns the unbinding. */
  attach(world: World): () => void {
    this.#world = world;
    glues.set(world, this);
    return () => {
      this.uninstall();
      glues.delete(world);
      this.#world = null;
    };
  }

  /** Starts loading the runtime (`start()`, alongside the Plugin loads); no-op while co-op is off. */
  beginLoad(): void {
    if (this.enabled) this.#loading ??= loadLocalCoop();
  }

  /**
   * Installs the runtime with the Game's device sources (`start()`, before the first Frame). A
   * failed load rejects (start() rolls back); co-op off resolves at once.
   */
  async install(devices: LocalCoopDevices): Promise<void> {
    if (!this.enabled || this.#runtime !== null) return;
    this.beginLoad();
    const module = await this.#loading!;
    const world = this.#world;
    if (world === null || this.#runtime !== null) return;
    this.#runtime = module.createLocalCoopRuntime({
      world,
      options: this.options,
      devices,
      physics: this.#physics,
      projectPrefab: this.#projectPrefab,
      view: () => this.#view,
      hudElement: (slot) => this.hud(slot),
      changed: (players) => {
        for (const listener of [...this.#listeners]) listener(players);
      },
    });
  }

  /** Disposes the runtime (stop(), a rolled-back start()). */
  uninstall(): void {
    const runtime = this.#runtime;
    this.#runtime = null;
    runtime?.dispose();
  }

  /** The browser Game's view (aspect, projector, Overlay size). */
  setView(view: LocalCoopView | null): void {
    this.#view = view ?? HEADLESS_VIEW;
  }

  /**
   * The HUD panel of `slot` (`.toy-player-hud`, `data-player="<n>"`), created once in the ui
   * document; null in a Game without a document (headless without a fake document).
   */
  hud(slot: LocalPlayerSlot): UiElement | null {
    let element = this.#hudElements.get(slot) ?? null;
    if (element !== null) return element;
    const document = this.#world?.resource("ui").document ?? null;
    if (document === null) return null;
    element = document.createElement("div");
    element.classList.add("toy-player-hud");
    element.setAttribute("data-player", String(slot + 1));
    this.#hudElements.set(slot, element);
    return element;
  }

  /** Adds a `game.localPlayers.onChange` listener; returns its removal. */
  onChange(listener: (players: readonly LocalPlayer[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** `respawnNearGroup`: false while the runtime is not installed (one Player, nobody to join). */
  respawn(entity: EntityId): boolean {
    return this.#runtime?.respawn(entity) ?? false;
  }
}
